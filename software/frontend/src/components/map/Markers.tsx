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

/**
 * An elevator door in the east wall: a floor pad and two sliding door panels.
 * `position` is the door spot where the robot waits on this floor. The text label
 * is drawn by the DOM label overlay (see DestinationLabels), not here.
 */
export function ElevatorMarker({ position }: { position: Point2D }) {
  return (
    <group position={toScene(position, 0)}>
      {/* pad the robot parks on */}
      <mesh position={[0, 0.015, 0]} receiveShadow>
        <boxGeometry args={[0.46, 0.03, 0.92]} />
        <meshStandardMaterial color={COLORS.blue} transparent opacity={0.35} />
      </mesh>
      {/* frame, then two door panels in front of it */}
      <mesh position={[0.24, 0.95, 0]} castShadow>
        <boxGeometry args={[0.06, 1.9, 1.1]} />
        <meshStandardMaterial color={COLORS.ink} />
      </mesh>
      {[-0.24, 0.24].map((z) => (
        <mesh key={z} position={[0.19, 0.9, z]} castShadow>
          <boxGeometry args={[0.04, 1.8, 0.46]} />
          <meshStandardMaterial color="#b9c4d6" metalness={0.5} roughness={0.35} />
        </mesh>
      ))}
    </group>
  );
}
