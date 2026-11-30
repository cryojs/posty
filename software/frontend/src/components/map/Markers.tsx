import { useFrame } from '@react-three/fiber';
import { memo, useRef } from 'react';
import * as THREE from 'three';
import type { Obstacle, Point2D } from '../../robot/types';
import { COLORS, toScene } from './coords';

const FLAT = -Math.PI / 2;

/**
 * A destination on the floor, drawn like a stamped map pin seen from above:
 * soft shadow, card-colored disc, ink ring and a red center dot.
 * `active` = it's the pending or current goal (the GoalMarker sits on top).
 */
export function DestinationPad({ position, active = false }: { position: Point2D; active?: boolean }) {
  const s = active ? 1.15 : 1;
  return (
    <group position={toScene(position, 0.012)} scale={[s, 1, s]}>
      <mesh rotation-x={FLAT} position={[0.03, -0.004, 0.04]}>
        <circleGeometry args={[0.34, 40]} />
        <meshBasicMaterial color={COLORS.ink} transparent opacity={0.13} depthWrite={false} />
      </mesh>
      <mesh rotation-x={FLAT}>
        <circleGeometry args={[0.3, 40]} />
        <meshBasicMaterial color={COLORS.robot} toneMapped={false} />
      </mesh>
      <mesh rotation-x={FLAT} position={[0, 0.002, 0]}>
        <ringGeometry args={[0.235, 0.3, 40]} />
        <meshBasicMaterial color={COLORS.ink} toneMapped={false} />
      </mesh>
      <mesh rotation-x={FLAT} position={[0, 0.003, 0]}>
        <circleGeometry args={[0.1, 28]} />
        <meshBasicMaterial color={COLORS.red} toneMapped={false} />
      </mesh>
    </group>
  );
}

/**
 * Where the robot is headed: a pad in the goal color, two ripples spreading
 * out from it, and a map pin bobbing above so it's findable from far away.
 */
// memo: it sits in the route layer, which re-renders every tick while the robot drives
export const GoalMarker = memo(function GoalMarker({ position, color }: { position: Point2D; color: string }) {
  const ripples = useRef<(THREE.Mesh | null)[]>([]);
  const pin = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    ripples.current.forEach((m, i) => {
      if (!m) return;
      const k = (t / 1.8 + i / 2) % 1; // 0..1, two rings half a cycle apart
      const sc = 1 + k * 2.2;
      m.scale.set(sc, sc, 1);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
    });
    if (pin.current) {
      pin.current.position.y = 0.95 + Math.sin(t * 2.4) * 0.06;
      pin.current.rotation.y = t * 0.8;
    }
  });
  return (
    <group position={toScene(position, 0.02)}>
      <mesh rotation-x={FLAT}>
        <circleGeometry args={[0.3, 40]} />
        <meshBasicMaterial color={COLORS.robot} toneMapped={false} />
      </mesh>
      <mesh rotation-x={FLAT} position={[0, 0.002, 0]}>
        <ringGeometry args={[0.22, 0.3, 40]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh rotation-x={FLAT} position={[0, 0.003, 0]}>
        <circleGeometry args={[0.1, 28]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      {[0, 1].map((i) => (
        <mesh key={i} ref={(m) => void (ripples.current[i] = m)} rotation-x={FLAT} position={[0, 0.004, 0]}>
          <ringGeometry args={[0.3, 0.34, 48]} />
          <meshBasicMaterial color={color} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
      {/* map pin: a ball with a point, tip down at the pad */}
      <group ref={pin}>
        <mesh position={[0, 0.16, 0]} castShadow>
          <sphereGeometry args={[0.16, 24, 16]} />
          <meshStandardMaterial color={color} roughness={0.45} />
        </mesh>
        <mesh position={[0, 0.0, 0]} rotation-x={Math.PI} castShadow>
          <coneGeometry args={[0.105, 0.3, 24]} />
          <meshStandardMaterial color={color} roughness={0.45} />
        </mesh>
        <mesh position={[0, 0.16, 0.0]}>
          <sphereGeometry args={[0.065, 16, 12]} />
          <meshBasicMaterial color={COLORS.robot} toneMapped={false} />
        </mesh>
      </group>
      {/* thin tether from the pin to the pad */}
      <mesh position={[0, 0.4, 0]}>
        <cylinderGeometry args={[0.008, 0.008, 0.8, 6]} />
        <meshBasicMaterial color={color} transparent opacity={0.5} />
      </mesh>
    </group>
  );
});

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
