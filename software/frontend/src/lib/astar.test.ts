import { describe, expect, it } from 'vitest';
import { astarCells, lineOfSight, planPath } from './astar';
import { cellToWorld, isBlocked, parseAsciiGrid, pathLength, worldToCell } from './grid';
import { floorPlan } from '../data/floorplan';

const open = parseAsciiGrid(
  [
    '#######',
    '#.....#',
    '#.....#',
    '#.....#',
    '#######',
  ],
  1,
);

const walled = parseAsciiGrid(
  [
    '#########',
    '#...#...#',
    '#...#...#',
    '#.......#',
    '#########',
  ],
  1,
);

const sealed = parseAsciiGrid(
  [
    '#######',
    '#..#..#',
    '#..#..#',
    '#######',
  ],
  1,
);

describe('grid transforms', () => {
  it('flips ascii rows so row 0 is the bottom', () => {
    // bottom-left interior cell is free, top border is wall
    expect(isBlocked(open, { cx: 1, cy: 1 })).toBe(false);
    expect(isBlocked(open, { cx: 1, cy: 4 })).toBe(true);
  });

  it('round-trips world ↔ cell', () => {
    const g = { ...open, resolution: 0.5, origin: { x: -2, y: 3 } };
    const c = { cx: 3, cy: 2 };
    expect(worldToCell(g, cellToWorld(g, c))).toEqual(c);
    expect(cellToWorld(g, c)).toEqual({ x: -2 + 3.5 * 0.5, y: 3 + 2.5 * 0.5 });
  });
});

describe('A*', () => {
  it('finds a straight path in open space', () => {
    const cells = astarCells(open, { cx: 1, cy: 2 }, { cx: 5, cy: 2 });
    expect(cells).not.toBeNull();
    expect(cells![0]).toEqual({ cx: 1, cy: 2 });
    expect(cells![cells!.length - 1]).toEqual({ cx: 5, cy: 2 });
  });

  it('routes around a wall through the gap', () => {
    const cells = astarCells(walled, { cx: 2, cy: 3 }, { cx: 6, cy: 3 })!;
    expect(cells).not.toBeNull();
    expect(cells.some((c) => c.cx === 4 && c.cy === 1)).toBe(true);
    expect(cells.every((c) => !isBlocked(walled, c))).toBe(true);
  });

  it('returns null when the goal is unreachable or blocked', () => {
    expect(astarCells(sealed, { cx: 1, cy: 1 }, { cx: 5, cy: 1 })).toBeNull();
    expect(astarCells(sealed, { cx: 1, cy: 1 }, { cx: 3, cy: 1 })).toBeNull();
  });

  it('smoothed world path keeps endpoints and never crosses walls', () => {
    const from = { x: 2.5, y: 3.5 };
    const to = { x: 6.5, y: 3.5 };
    const path = planPath(walled, from, to)!;
    expect(path[0]).toEqual(from);
    expect(path[path.length - 1]).toEqual(to);
    for (let i = 1; i < path.length; i++) expect(lineOfSight(walled, path[i - 1], path[i])).toBe(true);
  });

  it('reaches every destination on the placeholder floor plan', () => {
    for (const d of floorPlan.destinations) {
      const path = planPath(floorPlan.grid, floorPlan.dock, d.position);
      expect(path, d.name).not.toBeNull();
      expect(pathLength(path!)).toBeGreaterThan(0);
    }
  });
});
