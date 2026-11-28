import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { useRobot } from '../../robot/store';
import { RobotModel } from './RobotModel';
import { toScene, yawToScene } from './coords';

/** Robot at its live pose, smoothed between telemetry updates. */
export function RobotMarker() {
  const ref = useRef<THREE.Group>(null);
  const status = useRobot((s) => s.snapshot?.status ?? 'idle');

  useFrame((_, dt) => {
    const g = ref.current;
    const pose = useRobot.getState().snapshot?.pose;
    if (!g || !pose) return;
    const [x, , z] = toScene(pose);
    const k = 1 - Math.exp(-dt * 12);
    g.position.x += (x - g.position.x) * k;
    g.position.z += (z - g.position.z) * k;
    const target = yawToScene(pose.theta);
    let d = target - g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    g.rotation.y += d * k;
  });

  return (
    <group ref={ref} name="robot" scale={1.35}>
      <RobotModel status={status} />
    </group>
  );
}
