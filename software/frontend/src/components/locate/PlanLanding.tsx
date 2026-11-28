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
import { ENG_FRAME, FINAL_VH, ZOOM_TIME, drawTmu, zoomAt } from './tmuZoom';

/**
 * Second half of the order transition. The home page's map zoom ends on the floor plan
 * drawing, full screen, north up, centered on the robot's dock. This starts on that exact
 * frame, swaps in the 3D floor for it, and comes down and round to the control room's
 * follow camera while the view narrows onto the map panel. Then it fades out over the
 * live map, which is showing the same view.
 */

const DESCEND = 2.4;
const REVEAL = 0.6;
const HALF_FOV = THREE.MathUtils.degToRad(45 / 2);

interface Clock {
  /** when the descent started; null while waiting for the robot and the drawing */
  start: number | null;
  loaded: boolean;
  /** the map panel, in viewport pixels */
  panel: DOMRect | null;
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

/**
 * Starts straight down over the dock with north up, showing the same ground as the map's
 * last frame, and ends on the control room's follow camera. The full-screen view slides
 * its center and size onto the map panel at the same time, so the last frame is exactly
 * what the panel's own camera shows.
 */
function PlanRig({ clock, plan }: { clock: Clock; plan: FloorPlan }) {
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
    const a = (ENG_FRAME.bearing * Math.PI) / 180;
    const theta0 = Math.atan2(-Math.cos(a), Math.sin(a));
    const dTheta = Math.atan2(Math.sin(theta1 - theta0), Math.cos(theta1 - theta0));
    // the map's last frame shows FINAL_VH meters top to bottom of the screen
    const r0 = FINAL_VH / (2 * Math.tan(HALF_FOV));
    return { r0, r1, phi1, theta0, dTheta };
  }, [plan]);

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
    camera.updateMatrixWorld();

    // the view's "screen": the whole window at first, the map panel by the end
    const W = size.width;
    const H = size.height;
    const p = clock.panel ?? new DOMRect(0, 0, W, H);
    const s = smooth(0.25, 1, q);
    const vx = p.x * s;
    const vy = p.y * s;
    const vw = W + (p.width - W) * s;
    const vh = H + (p.height - H) * s;
    const near = Math.max(0.1, r * 0.005);
    const far = Math.max(r * 3, 200, Math.max(w, h) * 4);
    const unit = (2 * near * Math.tan(HALF_FOV)) / vh; // frustum units per pixel
    const cx = vx + vw / 2;
    const cy = vy + vh / 2;
    camera.near = near;
    camera.far = far;
    camera.projectionMatrix.makePerspective(-cx * unit, (W - cx) * unit, cy * unit, (cy - H) * unit, near, far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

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
  target,
  onDone,
}: {
  /** the robot (and so its map) is connected */
  ready: boolean;
  plan: FloorPlan | undefined;
  /** the control room's map panel, so the last frame lines up with it exactly */
  target: RefObject<HTMLElement | null>;
  onDone: () => void;
}) {
  const clock = useRef<Clock>({ start: null, loaded: false, panel: null });
  const root = useRef<HTMLDivElement>(null);
  const flat = useRef<HTMLCanvasElement>(null);
  const three = useRef<HTMLDivElement>(null);
  const [waiting, setWaiting] = useState(false);
  const readyRef = useRef(false);
  readyRef.current = ready && !!plan;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const onLoaded = useMemo(
    () => () => {
      clock.current.loaded = true;
    },
    [],
  );

  // the map's last frame, drawn again here so the hand-over from the home page is invisible
  useLayoutEffect(() => {
    const c = flat.current;
    if (!c) return;
    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(c.clientWidth * dpr);
      c.height = Math.round(c.clientHeight * dpr);
      const ctx = c.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawTmu(ctx, null, zoomAt(ZOOM_TIME), c.clientWidth, c.clientHeight);
    };
    draw();
    // the drawing may still be decoding on the very first frame
    const t = setTimeout(draw, 50);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const measure = () => {
      if (target.current) clock.current.panel = target.current.getBoundingClientRect();
    };
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [target]);

  useEffect(() => {
    const born = now();
    let raf = 0;
    const loop = () => {
      const t = now();
      const c = clock.current;
      // the map panel mounts after we do (once the robot's map arrives), so look for it
      if (!c.panel && target.current) c.panel = target.current.getBoundingClientRect();
      if (c.start == null && readyRef.current && c.panel && (c.loaded || !plan?.planImage)) c.start = t;
      setWaiting(c.start == null && t - born > 0.6);
      if (c.start != null) {
        const age = t - c.start;
        // the 3D floor is drawn to match the flat one, so a quick cross-fade is enough
        if (three.current) three.current.style.opacity = String(smooth(0, 0.15, age));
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
      aria-label="Zooming in on the floor plan"
      className="fixed inset-0 z-[100] cursor-pointer"
      style={{ backgroundColor: COLORS.background }}
    >
      <canvas ref={flat} className="absolute inset-0 h-full w-full" />
      {plan && (
        <div ref={three} className="absolute inset-0" style={{ opacity: 0 }}>
          <Canvas flat dpr={[1, 2]} camera={{ fov: 45, near: 0.1, far: 2000 }}>
            <color attach="background" args={[COLORS.background]} />
            <fog attach="fog" args={[COLORS.background, 30, 80]} />
            <PlanRig clock={clock.current} plan={plan} />
            {plan.planImage && (
              <Suspense fallback={null}>
                <PlanImage plan={plan} url={plan.planImage} onLoaded={onLoaded} />
              </Suspense>
            )}
          </Canvas>
        </div>
      )}
      {waiting && (
        <p className="fade-up absolute bottom-[10%] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-card/90 px-5 py-1 font-hand text-3xl text-ink sm:text-4xl">
          calling {BRAND.short}…
        </p>
      )}
    </div>
  );
}
