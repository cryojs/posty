import { Line } from '@react-three/drei';
import { useMemo } from 'react';
import type { Point2D } from '../../robot/types';
import { toScene } from './coords';

export function PathLine({
  path,
  color,
  dashed = false,
}: {
  path: Point2D[];
  color: string;
  dashed?: boolean;
}) {
  const points = useMemo(() => path.map((p) => toScene(p, 0.03)), [path]);
  if (points.length < 2) return null;
  return (
    <Line
      points={points}
      color={color}
      lineWidth={dashed ? 3 : 4}
      dashed={dashed}
      dashSize={0.25}
      gapSize={0.15}
      transparent
      opacity={dashed ? 0.9 : 1}
    />
  );
}
