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

type StreamState = 'connecting' | 'live' | 'offline';
const RETRY_MS = 5000;

/**
 * Live camera square. With a stream URL (web_video_server on the Pi) it shows the
 * robot's webcam; until that stream answers, and in the simulator, it renders the
 * 3D map from the robot's point of view instead. A dead stream is retried every
 * few seconds and whenever the robot reconnects.
 */
export function CameraFeed({ plan, streamUrl }: { plan: FloorPlan; streamUrl?: string }) {
  const connected = useRobot((s) => s.snapshot?.connected ?? false);
  const [state, setState] = useState<StreamState>('connecting');
  const [attempt, setAttempt] = useState(0);

  // try again after a failure, and right away when the robot (re)connects
  useEffect(() => {
    if (!streamUrl || state !== 'offline') return;
    const t = setTimeout(() => {
      setState('connecting');
      setAttempt((a) => a + 1);
    }, RETRY_MS);
    return () => clearTimeout(t);
  }, [streamUrl, state]);
  useEffect(() => {
    if (!streamUrl || !connected) return;
    setState('connecting');
    setAttempt((a) => a + 1);
  }, [streamUrl, connected]);

  const live = !!streamUrl && state === 'live';
  const src = streamUrl ? `${streamUrl}${streamUrl.includes('?') ? '&' : '?'}attempt=${attempt}` : undefined;
  const caption = !streamUrl
    ? ' (drawn from the map, not a real camera)'
    : live
      ? ''
      : state === 'connecting'
        ? ' (looking for the webcam… showing the map view)'
        : ' (no webcam stream, showing the map view)';

  return (
    <figure className="sketch-soft bg-card p-1.5 pb-0.5">
      <div className="relative aspect-video overflow-hidden bg-ink">
        {!live && (
          <Canvas flat dpr={1} gl={{ antialias: false }}>
            <color attach="background" args={[COLORS.background]} />
            <fog attach="fog" args={[COLORS.background, 3, 12]} />
            <OnboardCamera />
            <SceneContents plan={plan} interactive={false} />
          </Canvas>
        )}
        {src && (
          <img
            key={attempt}
            src={src}
            alt={`What ${BRAND.name} sees`}
            onLoad={() => setState('live')}
            onError={() => setState('offline')}
            className={`absolute inset-0 h-full w-full object-cover ${live ? '' : 'invisible'}`}
          />
        )}
        <div className="cam-scanlines pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1.5 rounded-sm bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-card">
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'animate-pulse bg-mail-red' : 'bg-ink-faint'}`} />
          {live ? 'LIVE' : connected ? 'REC' : 'OFF'}
        </div>
        <div className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-sm bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] text-card">
          <Clock />
        </div>
      </div>
      <figcaption className="font-hand text-lg leading-7 text-ink">
        {BRAND.short}-cam
        {caption && <span className="text-ink-faint">{caption}</span>}
      </figcaption>
    </figure>
  );
}
