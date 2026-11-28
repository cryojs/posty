import { MapControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { worldSize } from '../../lib/grid';
import { moveInput } from '../../lib/heldKeys';
import { LocateIcon, RedoIcon } from '../icons';
import type { FloorPlan } from '../../robot/types';
import { type Layers, useRobot } from '../../robot/store';
import { BRAND } from '../../brand';
import { DestinationLabelOverlay, DestinationLabelProjector, type LabelItem } from './DestinationLabels';
import { Map2D } from './Map2D';
import { SceneContents, isLargeMap } from './SceneContents';
import { COLORS, toScene } from './coords';

export type View = '3d' | '2d';

/** where the camera starts relative to the robot (meters): behind-left and up */
export const FOLLOW_OFFSET = new THREE.Vector3(-7, 9, 8);

/**
 * 3D camera. While `follow` is on it slides along with the robot, keeping
 * whatever angle and zoom you've chosen. Left-drag pans (and stops following,
 * so you can go look anywhere), right-drag rotates, scroll zooms.
 * Fog backs off as you zoom out so the far end of the building stays visible.
 */
function FollowCamera({ plan }: { plan: FloorPlan }) {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const controls = useRef<ComponentRef<typeof MapControls>>(null);
  const { w, h } = worldSize(plan.grid);
  const delta = useRef(new THREE.Vector3());
  const fwd = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  /** where we last put the target; if it moves anywhere else, the user panned */
  const expected = useRef(new THREE.Vector3());
  /** fly-to target from a log entry, eased toward over a few frames */
  const flyTo = useRef<THREE.Vector3 | null>(null);
  const seenFocus = useRef(useRobot.getState().focus?.seq ?? 0);

  useEffect(() => {
    const pose = useRobot.getState().snapshot?.pose ?? plan.dock;
    const [x, , z] = toScene(pose);
    const k = isLargeMap(plan) ? 1 : 0.9;
    camera.position.set(x + FOLLOW_OFFSET.x * k, FOLLOW_OFFSET.y * k, z + FOLLOW_OFFSET.z * k);
    const c = controls.current;
    if (!c) return;
    c.target.set(x, 0, z);
    expected.current.copy(c.target);
    c.update();
    const onChange = () => {
      if (c.target.distanceToSquared(expected.current) > 1e-6) useRobot.getState().setFollow(false);
      expected.current.copy(c.target);
    };
    c.addEventListener('change', onChange);
    return () => c.removeEventListener('change', onChange);
  }, [camera, plan]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    const st = useRobot.getState();
    const pose = st.snapshot?.pose;

    if (st.focus && st.focus.seq !== seenFocus.current) {
      seenFocus.current = st.focus.seq;
      const [fx, , fz] = toScene(st.focus.at);
      flyTo.current = new THREE.Vector3(fx, 0, fz);
    }
    if (st.follow) flyTo.current = null;
    if (flyTo.current) {
      const k = 1 - Math.exp(-dt * 6);
      delta.current.subVectors(flyTo.current, c.target).setY(0).multiplyScalar(k);
      c.target.add(delta.current);
      camera.position.add(delta.current);
      expected.current.copy(c.target);
      c.update();
      if (c.target.distanceTo(flyTo.current) < 0.05) flyTo.current = null;
    }

    // WASD / arrows: glide over the floor (the horizontal plane) relative to the
    // camera's compass heading, so it works at any tilt, even looking straight down.
    // Speed scales with zoom so it feels the same up close and zoomed out.
    const mv = moveInput();
    if (mv.x || mv.y) {
      if (st.follow) st.setFollow(false);
      flyTo.current = null;
      const dist = camera.position.distanceTo(c.target);
      const speed = Math.max(4, dist * 0.9) * (mv.fast ? 2.5 : 1);
      const az = c.getAzimuthalAngle();
      fwd.current.set(-Math.sin(az), 0, -Math.cos(az));
      right.current.set(Math.cos(az), 0, -Math.sin(az));
      delta.current
        .copy(fwd.current)
        .multiplyScalar(mv.y * speed * dt)
        .addScaledVector(right.current, mv.x * speed * dt);
      c.target.add(delta.current);
      camera.position.add(delta.current);
      expected.current.copy(c.target);
      c.update();
    } else if (st.follow && pose) {
      const [x, , z] = toScene(pose);
      const k = 1 - Math.exp(-dt * 4);
      delta.current.set((x - c.target.x) * k, 0, (z - c.target.z) * k);
      c.target.add(delta.current);
      camera.position.add(delta.current);
      expected.current.copy(c.target);
      c.update();
    }
    if (scene.fog instanceof THREE.Fog) {
      const d = camera.position.distanceTo(c.target);
      scene.fog.near = d * 2 + 10;
      scene.fog.far = d * 4 + 40;
    }
  });

  return (
    <MapControls
      ref={controls}
      makeDefault
      enableDamping={false}
      maxPolarAngle={Math.PI / 2.15}
      minDistance={2}
      maxDistance={Math.max(40, Math.max(w, h) * 1.2)}
    />
  );
}

/** Snap back to the robot. Dark while following; turns highlighter-yellow once you've wandered off. */
function FollowButton() {
  const follow = useRobot((s) => s.follow);
  const setFollow = useRobot((s) => s.setFollow);
  return (
    <button
      onClick={() => setFollow(true)}
      title={`Follow ${BRAND.name} again (F)`}
      className={`pointer-events-auto rounded-[9px_12px_8px_11px] border-2 border-ink px-3 py-1 text-sm font-semibold shadow-[2px_2px_0_var(--color-ink)] ${
        follow ? 'bg-ink text-card' : 'bg-marker text-ink hover:-translate-y-px'
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        <LocateIcon className="text-[15px]" />
        {follow ? `following ${BRAND.name.toLowerCase()}` : `back to ${BRAND.name.toLowerCase()}`}
      </span>
    </button>
  );
}

const LAYER_COPY: Record<keyof Layers, { label: string; hint: string }> = {
  plan: { label: 'floor plan', hint: 'the architect’s drawing of the floor' },
  lidar: { label: 'lidar', hint: 'what the robot’s lidar has mapped so far, plus its live sweep' },
};

function Toolbar({ view, setView, hasPlan }: { view: View; setView: (v: View) => void; hasPlan: boolean }) {
  const layers = useRobot((s) => s.layers);
  const setLayer = useRobot((s) => s.setLayer);
  const resetLidar = useRobot((s) => s.resetLidar);
  const [layersOpen, setLayersOpen] = useState(false);
  const keys = (Object.keys(LAYER_COPY) as (keyof Layers)[]).filter((k) => hasPlan || k !== 'plan');
  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-2">
      <div className="flex overflow-hidden rounded-[9px_12px_8px_11px] border-2 border-ink bg-card text-sm shadow-[2px_2px_0_var(--color-ink)]">
        {(['3d', '2d'] as const).map((v) => (
          <button
            key={v}
            onClick={() => {
              setView(v);
              // 3D starts on the robot; 2D starts on the whole floor
              useRobot.getState().setFollow(v === '3d');
            }}
            title={v === '3d' ? `3D, riding along with ${BRAND.name}` : 'Flat map of the whole floor: pan, zoom, click to send'}
            className={`px-3 py-1 font-semibold ${view === v ? 'bg-ink text-card' : 'text-ink hover:bg-marker'}`}
          >
            {v === '3d' ? '3D' : '2D map'}
          </button>
        ))}
      </div>
      <FollowButton />
      <div className="relative">
        <button
          onClick={() => setLayersOpen((o) => !o)}
          aria-expanded={layersOpen}
          className="rounded-[9px_12px_8px_11px] border-2 border-ink bg-card px-3 py-1 text-sm font-semibold text-ink shadow-[2px_2px_0_var(--color-ink)] hover:bg-marker"
        >
          layers ▾
        </button>
        {layersOpen && (
          <div className="absolute left-0 top-full z-10 mt-1.5 w-56 space-y-1.5 rounded-[9px_12px_8px_11px] border-2 border-ink bg-card p-2.5 shadow-[3px_3px_0_var(--color-ink)]">
            {keys.map((k) => (
              <label key={k} className="flex cursor-pointer items-start gap-2 text-sm text-ink">
                <input type="checkbox" checked={layers[k]} onChange={(e) => setLayer(k, e.target.checked)} className="mt-0.5 h-3.5 w-3.5 accent-mail-blue" />
                <span>
                  <span className="font-semibold">{LAYER_COPY[k].label}</span>
                  <span className="block text-xs text-ink-soft">{LAYER_COPY[k].hint}</span>
                </span>
              </label>
            ))}
            {layers.lidar && (
              <button onClick={resetLidar} className="text-sm text-ink-soft hover:text-mail-red">
                <span className="inline-flex items-center gap-1">
                  <RedoIcon className="text-[13px]" /> forget the lidar map and start over
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function MapScene({ plan }: { plan: FloorPlan }) {
  const [view, setView] = useState<View>('3d');
  const clickMode = useRobot((s) => s.clickMode);
  const poseAnchor = useRobot((s) => s.poseAnchor);
  const labels = useRef(new Map<string, HTMLElement>());
  const client = useRobot((s) => s.client);
  const large = isLargeMap(plan);
  // rooms are clickable labels; elevators on this floor get a passive label
  const labelItems: LabelItem[] = [
    ...plan.destinations,
    ...(client?.getBuilding().elevators ?? [])
      .filter((e) => e.doors[plan.floor])
      .map((e) => ({ id: e.id, name: `▲▼ ${e.name}`, position: e.doors[plan.floor], passive: true })),
  ];
  const { w, h } = worldSize(plan.grid);
  const aspect = w / h;
  const name = BRAND.name.toLowerCase();

  return (
    <div className="relative h-full w-full">
      {view === '3d' ? (
        <>
          <Canvas flat shadows dpr={[1, 2]} camera={{ fov: 45, near: 0.1, far: Math.max(200, Math.max(w, h) * 4) }}>
            <color attach="background" args={[COLORS.background]} />
            <fog attach="fog" args={[COLORS.background, 30, 80]} />
            <FollowCamera plan={plan} />
            <SceneContents plan={plan} />
            <DestinationLabelProjector destinations={labelItems} labels={labels} maxDistance={large ? 70 : Infinity} />
          </Canvas>
          <DestinationLabelOverlay destinations={labelItems} labels={labels} />
        </>
      ) : (
        <Map2D plan={plan} />
      )}

      <div className="pointer-events-none absolute left-3 right-3 top-3 flex flex-col items-start gap-2">
        <Toolbar view={view} setView={setView} hasPlan={!!plan.planImage} />
        {clickMode !== 'navigate' && (
          <p className="rounded-sm bg-marker px-1.5 font-hand text-xl leading-tight text-ink">
            {clickMode === 'obstacle'
              ? 'click the floor to drop a box in the way'
              : poseAnchor
                ? `now click the way ${name} is facing`
                : `click where ${name} is standing`}
          </p>
        )}
      </div>

      {view === '3d' && (
        // always-on overview of the whole floor; click it to send, or open the full 2D map
        <div
          className="absolute bottom-3 right-3 hidden overflow-hidden rounded-[6px_9px_7px_8px] border-2 border-ink bg-card shadow-[3px_3px_0_var(--color-ink)] sm:block"
          style={large ? { width: 'min(46%, 520px)', aspectRatio: `${aspect}` } : { width: 'min(30%, 260px)', aspectRatio: `${aspect}` }}
        >
          <Map2D
            plan={plan}
            mini
            onExpand={() => {
              setView('2d');
              useRobot.getState().setFollow(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
