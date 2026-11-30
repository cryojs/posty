import { Line } from '@react-three/drei';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useRobot } from '../../robot/store';
import type { Point2D } from '../../robot/types';
import { type Furniture, type FurnitureKind, ON_PLAN } from '../../robot/world';
import { COLORS } from './coords';

/**
 * The room fixtures (tables, desks, sofas, shelves, whiteboards…) drawn onto the floor plan
 * like an architect's furniture layout, so each room shows what it's for. Chairs, bins,
 * signs and people are left off: only the lidar finds those.
 */

const FILL: Partial<Record<FurnitureKind, string>> = {
  table: '#ecd9b8',
  'round-table': '#ecd9b8',
  'computer-desk': '#e3e0d8',
  'lab-bench': '#cdd6e2',
  rig: '#f0e3a0',
  counter: '#dcbf96',
  sofa: '#bcd5cf',
  armchair: '#e8c0aa',
  bench: '#e2cba8',
  shelf: '#d3c8b6',
  locker: '#c3cedc',
  vending: '#f0c0b8',
  pingpong: '#a9cdb3',
  whiteboard: COLORS.blue,
  screen: COLORS.blue,
  mat: '#dfe2e8',
};

/** The fixtures on this floor, for drawing. */
export function planFixtures(furniture: Furniture[], floor: number): Furniture[] {
  return furniture.filter((f) => f.floor === floor && ON_PLAN.has(f.kind));
}

export function fixtureFill(f: Furniture): string {
  return FILL[f.kind] ?? '#e5ddcf';
}

/** In the 3D map: flat shapes just above the floor drawing, with an ink outline. */
export const FloorDecor = memo(function FloorDecor({ floor }: { floor: number }) {
  const client = useRobot((s) => s.client);
  const items = useMemo(() => planFixtures(client?.getWorld?.()?.furniture ?? [], floor), [client, floor]);
  // memoised: new arrays every render would re-upload every shape and rebuild the outline
  const square = useMemo(() => items.filter((f) => f.kind !== 'round-table'), [items]);
  const round = useMemo(() => items.filter((f) => f.kind === 'round-table'), [items]);
  const squares = useRef<THREE.InstancedMesh>(null);
  const circles = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const c = new THREE.Color();
    const fill = (mesh: THREE.InstancedMesh | null, list: Furniture[]) => {
      if (!mesh) return;
      list.forEach((f, i) => {
        mesh.setMatrixAt(i, m.compose(new THREE.Vector3(f.center.x, 0.006, -f.center.y), flat, new THREE.Vector3(f.w, f.h, 1)));
        mesh.setColorAt(i, c.set(fixtureFill(f)));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    };
    fill(squares.current, square);
    fill(circles.current, round);
  }, [square, round]);

  const outline = useMemo(() => {
    const pts: [number, number, number][] = [];
    const y = 0.008;
    for (const f of square) {
      const x0 = f.center.x - f.w / 2;
      const x1 = f.center.x + f.w / 2;
      const z0 = -(f.center.y - f.h / 2);
      const z1 = -(f.center.y + f.h / 2);
      pts.push([x0, y, z0], [x1, y, z0], [x1, y, z0], [x1, y, z1], [x1, y, z1], [x0, y, z1], [x0, y, z1], [x0, y, z0]);
    }
    for (const f of round) {
      const r = f.w / 2;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const b = ((k + 1) / 16) * Math.PI * 2;
        pts.push([f.center.x + Math.cos(a) * r, y, -(f.center.y + Math.sin(a) * r)], [f.center.x + Math.cos(b) * r, y, -(f.center.y + Math.sin(b) * r)]);
      }
    }
    return pts;
  }, [square, round]);

  if (!items.length) return null;
  return (
    <>
      <instancedMesh key={`s${square.length}`} ref={squares} args={[undefined, undefined, square.length]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh key={`c${round.length}`} ref={circles} args={[undefined, undefined, round.length]}>
        <circleGeometry args={[0.5, 20]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      {outline.length > 0 && <Line points={outline} segments color={COLORS.ink} lineWidth={1} transparent opacity={0.7} />}
    </>
  );
});

/** In the 2D map: the same shapes on a canvas. `S` maps the map frame to the screen. */
export function drawFixtures(c: CanvasRenderingContext2D, items: Furniture[], S: (p: Point2D) => readonly [number, number], scale: number) {
  c.lineWidth = 1;
  c.strokeStyle = 'rgba(31,42,68,0.7)';
  for (const f of items) {
    c.fillStyle = fixtureFill(f);
    if (f.kind === 'round-table') {
      const [x, y] = S(f.center);
      c.beginPath();
      c.arc(x, y, (f.w / 2) * scale, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      continue;
    }
    const [x0, y0] = S({ x: f.center.x - f.w / 2, y: f.center.y + f.h / 2 });
    const w = f.w * scale;
    const h = f.h * scale;
    c.fillRect(x0, y0, w, h);
    if (w > 2 && h > 2) c.strokeRect(x0, y0, w, h);
  }
}
