import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import type { Obstacle, Point2D } from '../../robot/types';
import { COLORS, toScene } from './coords';

/** Pulsing ring where a goal is set. */
export function GoalMarker({ position, color }: { position: Point2D; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const s = 1 + 0.15 * Math.sin(clock.elapsedTime * 4);
    ref.current.scale.set(s, s, s);
  });
  return (
    <group position={toScene(position, 0.02)}>
      <mesh ref={ref} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.18, 0.26, 40]} />
        <meshBasicMaterial color={color} transparent opacity={0.9} />
      </mesh>
      <mesh position={[0, 0.35, 0]}>
        <coneGeometry args={[0.08, 0.2, 16]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} />
      </mesh>
    </group>
  );
}

export function ObstacleLayer({ obstacles }: { obstacles: Obstacle[] }) {
  return (
    <>
      {obstacles.map((o) => (
        <mesh key={o.id} position={toScene(o.center, 0.3)} castShadow>
          <boxGeometry args={[o.size * 0.9, 0.6, o.size * 0.9]} />
          <meshStandardMaterial
            color={COLORS.obstacle}
            emissive={COLORS.obstacle}
            emissiveIntensity={0.25}
            transparent
            opacity={0.85}
          />
        </mesh>
      ))}
    </>
  );
}
