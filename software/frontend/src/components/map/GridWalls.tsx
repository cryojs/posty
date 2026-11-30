import { Line } from '@react-three/drei';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { OCCUPIED } from '../../lib/grid';
import type { OccupancyGrid } from '../../robot/types';
import { COLORS } from './coords';

export const WALL_HEIGHT = 0.9;
/** above this many cells the ink outline costs more than it's worth */
const OUTLINE_MAX_CELLS = 20_000;

/**
 * Extrudes occupied cells into boxes (one instanced mesh, each horizontal run of
 * cells merged into one box), then on small maps traces the outer outline of
 * each wall blob in ink, so it reads like a pen drawing instead of a pile of cubes.
 */
export const GridWalls = memo(function GridWalls({
  grid,
  outline = true,
  height = WALL_HEIGHT,
  opacity = 1,
  color = COLORS.wall,
  base = 0,
}: {
  grid: OccupancyGrid;
  outline?: boolean;
  height?: number;
  opacity?: number;
  color?: string;
  /** how far above the floor the boxes start (m) */
  base?: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);

  const occ = (cx: number, cy: number) =>
    cx >= 0 && cy >= 0 && cx < grid.width && cy < grid.height && grid.data[cy * grid.width + cx] === OCCUPIED;

  /** [startCx, cy, length] per run */
  const runs = useMemo(() => {
    const out: [number, number, number][] = [];
    for (let cy = 0; cy < grid.height; cy++) {
      let start = -1;
      for (let cx = 0; cx <= grid.width; cx++) {
        const o = cx < grid.width && grid.data[cy * grid.width + cx] === OCCUPIED;
        if (o && start < 0) start = cx;
        else if (!o && start >= 0) {
          out.push([start, cy, cx - start]);
          start = -1;
        }
      }
    }
    return out;
  }, [grid]);

  const drawOutline = outline && grid.width * grid.height <= OUTLINE_MAX_CELLS;

  /** Line segments (pairs of points) along exposed edges, top and bottom, plus convex vertical corners. */
  const segments = useMemo(() => {
    if (!drawOutline) return [];
    const pts: [number, number, number][] = [];
    const r = grid.resolution;
    const ox = grid.origin.x;
    const oy = grid.origin.y;
    // corner (i, j) in grid-corner coordinates → scene
    const P = (i: number, j: number, h: number): [number, number, number] => [ox + i * r, h, -(oy + j * r)];
    const H = height + 0.002;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid, drawOutline, height]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const r = grid.resolution;
    runs.forEach(([cx, cy, len], i) => {
      const x = grid.origin.x + (cx + len / 2) * r;
      const y = grid.origin.y + (cy + 0.5) * r;
      m.makeScale(len, 1, 1).setPosition(x, base + height / 2, -y);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [runs, grid, height, base]);

  const r = grid.resolution;
  return (
    <>
      <instancedMesh key={runs.length} ref={ref} args={[undefined, undefined, runs.length]} castShadow receiveShadow>
        <boxGeometry args={[r, height, r]} />
        <meshStandardMaterial color={color} roughness={0.95} transparent={opacity < 1} opacity={opacity} />
      </instancedMesh>
      {segments.length > 0 && <Line points={segments} segments color={COLORS.ink} lineWidth={1.6} />}
    </>
  );
});
