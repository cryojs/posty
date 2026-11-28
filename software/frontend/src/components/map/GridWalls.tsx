import { Line } from '@react-three/drei';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { OCCUPIED, cellToWorld } from '../../lib/grid';
import type { OccupancyGrid } from '../../robot/types';
import { COLORS, toScene } from './coords';

export const WALL_HEIGHT = 0.9;

/**
 * Extrudes every occupied cell into a box (one instanced mesh), then traces
 * only the outer outline of each wall blob in ink, so it reads like a pen
 * drawing instead of a pile of cubes.
 */
export function GridWalls({ grid, outline = true }: { grid: OccupancyGrid; outline?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);

  const occ = (cx: number, cy: number) =>
    cx >= 0 && cy >= 0 && cx < grid.width && cy < grid.height && grid.data[cy * grid.width + cx] === OCCUPIED;

  const cells = useMemo(() => {
    const out: [number, number, number][] = [];
    for (let cy = 0; cy < grid.height; cy++)
      for (let cx = 0; cx < grid.width; cx++)
        if (grid.data[cy * grid.width + cx] === OCCUPIED)
          out.push(toScene(cellToWorld(grid, { cx, cy }), WALL_HEIGHT / 2));
    return out;
  }, [grid]);

  /** Line segments (pairs of points) along exposed edges, top and bottom, plus convex vertical corners. */
  const segments = useMemo(() => {
    const pts: [number, number, number][] = [];
    const r = grid.resolution;
    const ox = grid.origin.x;
    const oy = grid.origin.y;
    // corner (i, j) in grid-corner coordinates → scene
    const P = (i: number, j: number, h: number): [number, number, number] => [ox + i * r, h, -(oy + j * r)];
    const H = WALL_HEIGHT + 0.002;
    const seg = (a: [number, number], b: [number, number]) => {
      pts.push(P(a[0], a[1], H), P(b[0], b[1], H));
      pts.push(P(a[0], a[1], 0.004), P(b[0], b[1], 0.004));
    };
    for (let cy = 0; cy < grid.height; cy++)
      for (let cx = 0; cx < grid.width; cx++) {
        if (!occ(cx, cy)) continue;
        const L = !occ(cx - 1, cy);
        const R = !occ(cx + 1, cy);
        const D = !occ(cx, cy - 1);
        const U = !occ(cx, cy + 1);
        if (L) seg([cx, cy], [cx, cy + 1]);
        if (R) seg([cx + 1, cy], [cx + 1, cy + 1]);
        if (D) seg([cx, cy], [cx + 1, cy]);
        if (U) seg([cx, cy + 1], [cx + 1, cy + 1]);
        // vertical edges at convex corners
        const vert = (i: number, j: number) => pts.push(P(i, j, 0), P(i, j, H));
        if (L && D) vert(cx, cy);
        if (R && D) vert(cx + 1, cy);
        if (L && U) vert(cx, cy + 1);
        if (R && U) vert(cx + 1, cy + 1);
      }
    return pts;
  }, [grid]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    cells.forEach((p, i) => {
      m.makeTranslation(p[0], p[1], p[2]);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [cells]);

  const r = grid.resolution;
  return (
    <>
      <instancedMesh ref={ref} args={[undefined, undefined, cells.length]} castShadow receiveShadow>
        <boxGeometry args={[r, WALL_HEIGHT, r]} />
        <meshStandardMaterial color={COLORS.wall} roughness={0.95} />
      </instancedMesh>
      {outline && segments.length > 0 && <Line points={segments} segments color={COLORS.ink} lineWidth={1.6} />}
    </>
  );
}
