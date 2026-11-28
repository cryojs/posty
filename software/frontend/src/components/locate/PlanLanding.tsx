import { useTexture } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type RefObject, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { worldSize } from '../../lib/grid';
import { useRobot } from '../../robot/store';
import type { FloorPlan } from '../../robot/types';
import { FOLLOW_OFFSET } from '../map/MapScene';
import { SceneContents, isLargeMap } from '../map/SceneContents';
import { COLORS, toScene } from '../map/coords';
import { clamp01, now, smooth } from './motion';
import { END_VH, ENG_FRAME, HANDOFF_VH, IN_TIME, drawTmu, inVh, mapView } from './tmuZoom';

/**
 * The Order transition's second half. The home page zooms in until the floor plan fills
 * the screen and hands over the zoom's start time; this carries on with the very same
 * zoom curve (tmuZoom's inVh), so there's no pause at the page change. The flat drawing
 * keeps zooming until the 3D floor is ready, then the 3D view takes over: still coming
 * down, it tips and turns onto the control room's follow camera while its view narrows
 * onto the map panel. Then it fades out over the live map, which shows the same view.
 *
 * A map with no drawing (the lidar map) is drawn in 3D the way the control room draws it
 * (pencil grid and the walls the lidar found), so the zoom still lands on exactly what
 * the map panel shows. The architect's drawing doesn't match the lidar map line for line,
 * so the hand-over is a slower dissolve instead of a quick cross-fade.
 */

const REVEAL = 0.6;
/** cross-fade from the flat drawing to the 3D floor: quick when they match, a dissolve when they don't */
const XFADE_MATCHED = 0.15;
const XFADE_DISSOLVE = 0.9;
const HALF_FOV = THREE.MathUtils.degToRad(45 / 2);
const lg = Math.log;

interface Clock {
  /** when the zoom in started (performance.now() seconds), from the home page */
  inStart: number;
  /** the 3D floor has its drawing and can take over */
  loaded: boolean;
  /** the map panel, in viewport pixels */
  panel: DOMRect | null;
}

/** How far through the 3D part of the zoom we are at `vh` (0 at the hand-over, 1 at the follow camera). */
const through = (vh: number) => clamp01((lg(HANDOFF_VH) - lg(vh)) / (lg(HANDOFF_VH) - lg(END_VH)));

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

/** The control room's own 3D floor (grid and walls), for maps without a drawing; ready once drawn. */
function MapFloor({ plan, onLoaded }: { plan: FloorPlan; onLoaded: () => void }) {
  const drawn = useRef(false);
  useFrame(() => {
    if (drawn.current) return;
    drawn.current = true;
    onLoaded();
  });
  return <SceneContents plan={plan} interactive={false} />;
}

/**
 * Straight down over the dock with north up at the hand-over (showing the same ground as
 * the flat drawing), ending on the control room's follow camera. The full-screen view
 * slides its center and size onto the map panel on the way, so the last frame is exactly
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
    return { r1, phi1, theta0, dTheta };
  }, [plan]);

  const target = useMemo(() => new THREE.Vector3(), []);
  const sph = useMemo(() => new THREE.Spherical(), []);

  useFrame(() => {
    const pose = useRobot.getState().snapshot?.pose ?? plan.dock;
    const [x, , z] = toScene(pose);
    target.set(x, 0, z);
    const vh = inVh(now() - clock.inStart);
    const s = through(vh);
    const { r1, phi1, theta0, dTheta } = path;
    // distance that shows `vh` meters, landing exactly on the follow camera's distance
    const r = Math.max(r1, vh / (2 * Math.tan(HALF_FOV)));
    sph.set(r, Math.max(0.002, phi1 * smooth(0.15, 1, s)), theta0 + dTheta * smooth(0.1, 1, s));
    camera.position.setFromSpherical(sph).add(target);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.updateMatrixWorld();

    // the view's "screen": the whole window at the hand-over, the map panel by the end
    const W = size.width;
    const H = size.height;
    const p = clock.panel ?? new DOMRect(0, 0, W, H);
    const k = smooth(0.05, 1, s);
    const vx = p.x * k;
    const vy = p.y * k;
    const vw = W + (p.width - W) * k;
    const vhPx = H + (p.height - H) * k;
    const near = Math.max(0.1, r * 0.005);
    const far = Math.max(r * 3, 200, Math.max(w, h) * 4);
    const unit = (2 * near * Math.tan(HALF_FOV)) / vhPx; // frustum units per pixel
    const cx = vx + vw / 2;
    const cy = vy + vhPx / 2;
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
  inStart,
  plan,
  target,
  onDone,
}: {
  /** when the home page started the zoom in (performance.now() seconds) */
  inStart: number;
  plan: FloorPlan | undefined;
  /** the control room's map panel, so the last frame lines up with it exactly */
  target: RefObject<HTMLElement | null>;
  onDone: () => void;
}) {
  // a reload (or a stale history entry) has no running zoom: just play the 3D part
  const start = now() - inStart < IN_TIME + 2 ? inStart : now() - IN_TIME * 0.62;
  const clock = useRef<Clock>({ inStart: start, loaded: false, panel: null });
  const root = useRef<HTMLDivElement>(null);
  const flat = useRef<HTMLCanvasElement>(null);
  const three = useRef<HTMLDivElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const onLoaded = useMemo(
    () => () => {
      clock.current.loaded = true;
    },
    [],
  );

  useEffect(() => {
    const measure = () => {
      if (target.current) clock.current.panel = target.current.getBoundingClientRect();
    };
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [target]);

  useEffect(() => {
    let raf = 0;
    let handed = false;
    let handedAt = 0;
    /** when the fade out over the control room began (0 = not yet) */
    let fadeAt = 0;
    const xfade = plan?.planImage ? XFADE_MATCHED : XFADE_DISSOLVE;
    const loop = () => {
      const t = now();
      const c = clock.current;
      // the map panel mounts after we do (once the robot's map arrives), so look for it
      if (!c.panel && target.current) c.panel = target.current.getBoundingClientRect();
      const vh = inVh(t - c.inStart);
      // until the 3D floor is ready, the flat drawing keeps zooming straight down
      const fl = flat.current;
      if (!handed && fl) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (fl.width !== Math.round(fl.clientWidth * dpr)) fl.width = Math.round(fl.clientWidth * dpr);
        if (fl.height !== Math.round(fl.clientHeight * dpr)) fl.height = Math.round(fl.clientHeight * dpr);
        const ctx = fl.getContext('2d')!;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawTmu(ctx, null, mapView(Math.max(vh, END_VH)), fl.clientWidth, fl.clientHeight);
      }
      if (!handed && !fadeAt && t - c.inStart > IN_TIME + 3) {
        // the robot's map never arrived: fade out of the way and let the control room say why
        fadeAt = t;
      }
      if (!handed && !fadeAt && c.loaded && c.panel && plan) {
        handed = true;
        handedAt = t;
      }
      if (handed) {
        if (three.current) three.current.style.opacity = String(smooth(0, xfade, t - handedAt));
        // fade out once the zoom has landed, but never before the 3D floor has fully faded in
        if (!fadeAt && t >= Math.max(c.inStart + IN_TIME, handedAt + xfade)) fadeAt = t;
      }
      if (fadeAt) {
        if (root.current) root.current.style.opacity = String(1 - smooth(0, REVEAL, t - fadeAt));
        if (t - fadeAt >= REVEAL) {
          onDoneRef.current();
          return;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [plan, target]);

  // a click jumps to the end of the zoom
  const skip = () => {
    clock.current.inStart = Math.min(clock.current.inStart, now() - IN_TIME);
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
            {plan.planImage ? (
              <Suspense fallback={null}>
                <PlanImage plan={plan} url={plan.planImage} onLoaded={onLoaded} />
              </Suspense>
            ) : (
              <MapFloor plan={plan} onLoaded={onLoaded} />
            )}
          </Canvas>
        </div>
      )}
    </div>
  );
}
