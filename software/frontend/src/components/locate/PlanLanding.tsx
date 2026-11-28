import { useTexture } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type RefObject, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { BRAND } from '../../brand';
import { worldSize } from '../../lib/grid';
import { useRobot } from '../../robot/store';
import type { FloorPlan } from '../../robot/types';
import { FOLLOW_OFFSET } from '../map/MapScene';
import { isLargeMap } from '../map/SceneContents';
import { COLORS, toScene } from '../map/coords';
import { clamp01, now, smooth } from './motion';
import { STATIONS, type Station } from './stations';

/**
 * Second half of the order transition. The home page's globe dives until the screen is
 * plain paper; this starts on that same paper, top-down over the station with north up
 * (as the globe had it), and comes down and round to the control room's follow camera.
 * Then it fades out over the live map, which is showing the same view.
 */

const DESCEND = 2.4;
const REVEAL = 0.6;

interface Clock {
  /** when the descent started; null while waiting for the robot and the drawing */
  start: number | null;
  loaded: boolean;
}

function PlanImage({ plan, url, onLoaded }: { plan: FloorPlan; url: string; onLoaded: () => void }) {
  const tex = useTexture(url);
  useLayoutEffect(() => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    onLoaded();
  }, [tex, onLoaded]);
  const { w, h } = worldSize(plan.grid);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[plan.grid.origin.x + w / 2, 0.002, -(plan.grid.origin.y + h / 2)]}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

function PlanRig({ clock, plan, station }: { clock: Clock; plan: FloorPlan; station: Station }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const scene = useThree((s) => s.scene);
  const size = useThree((s) => s.size);
  const { w, h } = worldSize(plan.grid);

  const path = useMemo(() => {
    const k = isLargeMap(plan) ? 1 : 0.9;
    const end = FOLLOW_OFFSET.clone().multiplyScalar(k);
    const r1 = end.length();
    const phi1 = Math.acos(end.y / r1);
    const theta1 = Math.atan2(end.x, end.z);
    // compass north in the map frame, then in the scene (x, -y); the camera sits south of it
    const a = (station.mapXBearing * Math.PI) / 180;
    const theta0 = Math.atan2(-Math.cos(a), Math.sin(a));
    const dTheta = Math.atan2(Math.sin(theta1 - theta0), Math.cos(theta1 - theta0));
    const fit = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, size.width / Math.max(1, size.height));
    // start high enough that the building is a small drawing in the middle of the paper
    const r0 = Math.max(w, h) / 0.3 / fit;
    return { r0, r1, phi1, theta0, dTheta };
  }, [plan, station, camera, size, w, h]);

  const target = useMemo(() => new THREE.Vector3(), []);
  const sph = useMemo(() => new THREE.Spherical(), []);

  useFrame(() => {
    const pose = useRobot.getState().snapshot?.pose ?? plan.dock;
    const [x, , z] = toScene(pose);
    target.set(x, 0, z);
    const q = clock.start == null ? 0 : clamp01((now() - clock.start) / DESCEND);
    const { r0, r1, phi1, theta0, dTheta } = path;
    const r = r0 * (r1 / r0) ** smooth(0, 1, q);
    sph.set(r, Math.max(0.002, phi1 * smooth(0.4, 1, q)), theta0 + dTheta * smooth(0.35, 1, q));
    camera.position.setFromSpherical(sph).add(target);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.near = Math.max(0.1, r * 0.005);
    camera.far = Math.max(r * 3, 200, Math.max(w, h) * 4);
    camera.updateProjectionMatrix();
    if (scene.fog instanceof THREE.Fog) {
      // same fog rule as the control room's camera
      scene.fog.near = r * 2 + 10;
      scene.fog.far = r * 4 + 40;
    }
  });
  return null;
}

export function PlanLanding({
  ready,
  plan,
  stationId,
  target,
  onDone,
}: {
  /** the robot (and so its map) is connected */
  ready: boolean;
  plan: FloorPlan | undefined;
  stationId?: string;
  /** the control room's map panel, so the last frame lines up with it exactly */
  target: RefObject<HTMLElement | null>;
  onDone: () => void;
}) {
  const station = STATIONS.find((s) => s.id === stationId) ?? STATIONS[0];
  const clock = useRef<Clock>({ start: null, loaded: false });
  const root = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [waiting, setWaiting] = useState(false);
  const readyRef = useRef(false);
  readyRef.current = ready && !!plan && !!rect;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const onLoaded = useMemo(() => () => (clock.current.loaded = true), []);

  useEffect(() => {
    const measure = () => setRect(target.current?.getBoundingClientRect() ?? null);
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [target]);

  useEffect(() => {
    const born = now();
    let raf = 0;
    let measured = false;
    const loop = () => {
      const t = now();
      const c = clock.current;
      // the map panel mounts after we do (once the robot's map arrives), so look for it
      if (!measured && target.current) {
        measured = true;
        setRect(target.current.getBoundingClientRect());
      }
      if (c.start == null && readyRef.current && (c.loaded || !plan?.planImage)) c.start = t;
      setWaiting(c.start == null && t - born > 0.4);
      if (c.start != null) {
        const age = t - c.start;
        if (wrap.current) wrap.current.style.opacity = String(smooth(0, 0.25, age / DESCEND));
        if (root.current) root.current.style.opacity = String(1 - smooth(DESCEND, DESCEND + REVEAL, age));
        if (age >= DESCEND + REVEAL) {
          onDoneRef.current();
          return;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [plan, target]);

  const skip = () => {
    const c = clock.current;
    if (c.start != null) c.start = Math.min(c.start, now() - DESCEND);
  };

  return (
    <div
      ref={root}
      onClick={skip}
      role="status"
      aria-label={`Zooming in on ${station.name}`}
      className="fixed inset-0 z-[100] cursor-pointer"
      style={{ backgroundColor: COLORS.background }}
    >
      {plan && rect && (
        <div ref={wrap} className="absolute" style={{ opacity: 0, left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
          <Canvas flat dpr={[1, 2]} camera={{ fov: 45, near: 0.1, far: 2000 }}>
            <color attach="background" args={[COLORS.background]} />
            <fog attach="fog" args={[COLORS.background, 30, 80]} />
            <PlanRig clock={clock.current} plan={plan} station={station} />
            {plan.planImage && (
              <Suspense fallback={null}>
                <PlanImage plan={plan} url={plan.planImage} onLoaded={onLoaded} />
              </Suspense>
            )}
          </Canvas>
        </div>
      )}
      {waiting && (
        <p className="fade-up absolute inset-x-4 bottom-[12%] text-center font-hand text-3xl text-ink sm:text-4xl">
          calling {BRAND.short}…
        </p>
      )}
    </div>
  );
}
