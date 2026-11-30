import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { Line2, LineGeometry, LineMaterial } from 'three-stdlib';
import type { Point2D } from '../../robot/types';
import { toScene } from './coords';

/**
 * A fat line along a route. Drawn like drei's <Line>, but the material is made once and kept:
 * drei's disposes its material whenever the points change, and the route changes every tick
 * while the robot drives, so the GPU recompiled the line shader several times a second.
 * Here only the geometry is swapped.
 */
export function PathLine({ path, color, dashed = false }: { path: Point2D[]; color: string; dashed?: boolean }) {
  const size = useThree((s) => s.size);
  const line = useMemo(() => new Line2(), []);
  const material = useMemo(() => new LineMaterial(), []);
  useEffect(() => () => material.dispose(), [material]);

  const geometry = useMemo(() => {
    const g = new LineGeometry();
    g.setPositions(path.flatMap((p) => toScene(p, 0.03)));
    return g;
  }, [path]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useLayoutEffect(() => {
    line.geometry = geometry;
    line.computeLineDistances();
  }, [line, geometry]);

  useLayoutEffect(() => {
    if (dashed) material.defines.USE_DASH = '';
    else delete material.defines.USE_DASH;
    material.needsUpdate = true;
  }, [dashed, material]);

  if (path.length < 2) return null;
  return (
    <primitive object={line}>
      <primitive
        object={material}
        attach="material"
        color={color}
        linewidth={dashed ? 3 : 4}
        resolution={[size.width, size.height]}
        dashed={dashed}
        dashSize={0.25}
        gapSize={0.15}
        transparent
        opacity={dashed ? 0.9 : 1}
      />
    </primitive>
  );
}
