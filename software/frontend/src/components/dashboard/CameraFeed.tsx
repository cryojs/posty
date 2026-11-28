import { PerspectiveCamera } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { SceneContents } from '../map/SceneContents';
import { COLORS, toScene } from '../map/coords';
import { BRAND } from '../../brand';
import { useRobot } from '../../robot/store';
import type { FloorPlan } from '../../robot/types';

/** Camera mounted on the robot's front, following its live pose. */
function OnboardCamera() {
  const ref = useRef<THREE.PerspectiveCamera>(null);
  const look = new THREE.Vector3();
  useFrame(() => {
    const cam = ref.current;
    const pose = useRobot.getState().snapshot?.pose;
    if (!cam || !pose) return;
    const [x, , z] = toScene(pose);
    // just ahead of the robot's front face, 0.4 m up (clear of its own body)
    cam.position.set(x + Math.cos(pose.theta) * 0.32, 0.4, z - Math.sin(pose.theta) * 0.32);
    look.set(x + Math.cos(pose.theta) * 3, 0.3, z - Math.sin(pose.theta) * 3);
    cam.lookAt(look);
  });
  return <PerspectiveCamera ref={ref} makeDefault fov={70} near={0.05} far={30} />;
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return <>{now.toLocaleTimeString([], { hour12: false })}</>;
}

/**
 * Live camera square. In simulation it renders the 3D world from the robot's
 * point of view; on the real robot this becomes an <img> pointing at an MJPEG
 * stream (e.g. web_video_server).
 */
export function CameraFeed({ plan, streamUrl }: { plan: FloorPlan; streamUrl?: string }) {
  const connected = useRobot((s) => s.snapshot?.connected ?? false);
  // a polaroid taped to the dashboard
  return (
    <figure className="relative rotate-[0.8deg] bg-card p-2 pb-1 shadow-[1px_3px_6px_rgba(31,42,68,.18),0_0_0_1px_rgba(31,42,68,.08)]">
      <span className="tape -top-3 left-1/2 -translate-x-1/2 rotate-[-3deg]" />
      <div className="relative aspect-video overflow-hidden bg-ink">
        {streamUrl ? (
          <img src={streamUrl} alt={`What ${BRAND.name} sees`} className="h-full w-full object-cover" />
        ) : (
          <Canvas flat dpr={1} gl={{ antialias: false }}>
            <color attach="background" args={[COLORS.background]} />
            <fog attach="fog" args={[COLORS.background, 3, 12]} />
            <OnboardCamera />
            <SceneContents plan={plan} interactive={false} />
          </Canvas>
        )}
        <div className="cam-scanlines pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1.5 rounded-sm bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-card">
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'animate-pulse bg-mail-red' : 'bg-ink-faint'}`} />
          {connected ? 'REC' : 'OFF'}
        </div>
        <div className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-sm bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] text-card">
          <Clock />
        </div>
      </div>
      <figcaption className="font-hand text-xl leading-8 text-ink">
        {BRAND.name.toLowerCase()}-cam{streamUrl ? '' : <span className="text-ink-faint"> (pretend camera, it's a sim)</span>}
      </figcaption>
    </figure>
  );
}
